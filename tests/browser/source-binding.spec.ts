import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures.js';
import {
  contractResponse,
  createMatter,
  get,
  ownedDocx,
  ownedUnsupportedPreviewDocx,
  docxQuote,
  post,
  reviewPath,
  seedReview,
  waitForDocument,
  type SeededReview,
} from './support/api.js';
import { responseGate } from './support/response-gate.js';
import {
  expectNoOverflow,
  expectReviewEvicted,
  finding,
  observeForbiddenReviewContent,
  openReview,
  reviews,
  section,
  signIn,
} from './support/ui.js';

const quote = 'Repeated Café e\u0301 🧾: notice is 30 days.';
const replacement = 'Repeated Café e\u0301 🧾: notice is 60 days.';
const area = (page: Page) =>
  page.getByRole('region', { name: 'DOCX target inspection', exact: true });
const proposals = (page: Page) => page.getByRole('region', { name: 'Edit proposals', exact: true });
function repeatedDocx() {
  // Owned derivative: two identical Unicode paragraphs in the original pinned synthetic package.
  return execFileSync(
    '/usr/bin/python3',
    [
      '-I',
      '-B',
      '-c',
      [
        'import io,sys,zipfile',
        'from xml.sax.saxutils import escape',
        'original=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))',
        'text=sys.argv[1]',
        'p="<w:p><w:r><w:t xml:space=\\"preserve\\">"+escape(text)+"</w:t></w:r></w:p>"',
        "main=('<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>'+p+p+'</w:body></w:document>').encode()",
        'output=io.BytesIO()',
        'with zipfile.ZipFile(output,"w",compression=zipfile.ZIP_DEFLATED) as result:',
        ' for info in original.infolist():',
        '  result.writestr(info,main if info.filename=="word/document.xml" else original.read(info.filename))',
        'sys.stdout.buffer.write(output.getvalue())',
      ].join('\n'),
      quote,
    ],
    { input: ownedDocx(), maxBuffer: 1_000_000, timeout: 15_000 },
  );
}
async function seedDocx(
  page: Page,
  label: string,
  original?: { bytes: Buffer; quote: string },
): Promise<SeededReview> {
  const matter = await createMatter(page, label);
  const { job } = await post(
    page,
    'ingestion-response',
    `/matters/${matter.id}/documents`,
    {
      filename: 'Owned repeated Unicode.docx',
      mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      contentBase64: (original?.bytes ?? repeatedDocx()).toString('base64'),
    },
    202,
  );
  const documentId = await waitForDocument(page, matter.id, job.id);
  const { document } = await get(
    page,
    'document-response',
    `/matters/${matter.id}/documents/${documentId}`,
  );
  const bytes = Buffer.from(document.extractionVersion.normalizedText);
  const needle = Buffer.from(original?.quote ?? quote);
  const first = bytes.indexOf(needle);
  const startByte = original ? first : bytes.indexOf(needle, first + 1);
  expect(first).toBeGreaterThanOrEqual(0);
  if (!original) expect(startByte).toBeGreaterThan(first);
  const { evidence: span } = await post(
    page,
    'evidence-response',
    `/matters/${matter.id}/documents/${documentId}/evidence`,
    { startByte, endByte: startByte + needle.length },
  );
  const { review: created } = await post(page, 'review-response', `/matters/${matter.id}/reviews`, {
    title: `Synthetic ${label} review`,
    documentIds: [documentId],
  });
  const { review: detail } = await post(
    page,
    'review-response',
    `/matters/${matter.id}/reviews/${created.review.id}/findings`,
    {
      title: 'Notice wording',
      details: 'Owned second identical Unicode paragraph.',
      spanIds: [span.id],
      expectedRevision: created.review.revision,
    },
  );
  return { matter, documentId, uncitedDocumentId: documentId, span, detail };
}
async function savedProposal(page: Page, seed: SeededReview) {
  const { workspace } = await post(
    page,
    'edit-proposal-mutation-response',
    `${reviewPath(seed)}/edit-proposals`,
    {
      operationId: randomUUID(),
      expectedRevision: seed.detail.review.revision,
      findingId: seed.detail.findings[0]!.id,
      spanId: seed.span.id,
      replacementText: replacement,
      rationale: 'Owned exact source target inspection.',
    },
    201,
  );
  seed.detail.review = workspace.review;
  const proposal = workspace.proposals[0]!;
  await openReview(page, seed);
  await reviews(page).getByRole('button', { name: 'Edit proposals', exact: true }).click();
  await proposals(page)
    .getByRole('button', { name: 'Proposal for Notice wording', exact: true })
    .click();
  await expect(area(page)).toBeVisible();
  return {
    proposal,
    version: workspace.versions[0]!,
    path: `/api${reviewPath(seed)}/edit-proposals/${proposal.id}/versions/1/source-binding`,
  };
}
async function inspect(page: Page) {
  await area(page).getByRole('button', { name: 'Inspect DOCX target', exact: true }).click();
}

test('DOCX target inspection resolves the second identical Unicode paragraph and hides historical results', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const seed = await seedDocx(page, 'DOCX target second occurrence');
  const { proposal, path } = await savedProposal(page, seed);
  const response = page.waitForResponse((item) => new URL(item.url()).pathname === path);
  await inspect(page);
  const { inspection } = await contractResponse(
    'proposal-source-binding-response',
    await response,
    200,
  );
  expect(inspection.status).toBe('resolved');
  if (inspection.status !== 'resolved') throw new Error('Owned DOCX target was not resolved.');
  expect(inspection.sourceSpan).toEqual(seed.span);
  expect(inspection.target.path[2]?.sameNameIndex).toBe(2);
  expect(inspection.target.startByte).toBe(0);
  expect(inspection.target.endByte).toBe(Buffer.byteLength(quote));
  await expect(area(page)).toContainText('Passage located in the original DOCX');
  await expect(area(page)).toContainText('Main document · Paragraph 2');
  await expect(area(page).getByText(inspection.target.nodeSha256, { exact: true })).toBeHidden();
  await area(page).getByText('DOCX target details', { exact: true }).click();
  await expect(area(page).getByText(inspection.target.nodeSha256, { exact: true })).toBeVisible();
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expectNoOverflow(page);
    if (
      surface === 'built' &&
      process.env.LEGAL_BROWSER_SOURCE_BINDING_CAPTURE === '1' &&
      !process.env.CI
    ) {
      const directory = resolve(import.meta.dirname, '../../.artifacts/proposal-source-binding');
      await mkdir(directory, { recursive: true });
      await area(page).scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(directory, `${width}-resolved.png`), fullPage: true });
    }
  }
  const current = (
    await get(page, 'edit-proposal-workspace-response', `${reviewPath(seed)}/edit-proposals`)
  ).workspace;
  await post(
    page,
    'edit-proposal-mutation-response',
    `${reviewPath(seed)}/edit-proposals/${proposal.id}/versions`,
    {
      operationId: randomUUID(),
      expectedRevision: current.review.revision,
      expectedContentVersion: 1,
      replacementText: 'Owned newer replacement.',
      rationale: 'Owned version fence.',
    },
    201,
  );
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    proposals(page).getByRole('combobox', { name: 'Proposal version', exact: true }),
  ).toHaveValue('2');
  await expect(area(page)).not.toContainText('Passage located');
  await proposals(page)
    .getByRole('combobox', { name: 'Proposal version', exact: true })
    .selectOption('1');
  await expect(area(page)).toContainText(
    'Target inspection is available on the current proposal version.',
  );
  await expect(
    area(page).getByRole('button', { name: 'Inspect DOCX target', exact: true }),
  ).toBeDisabled();
});

test('text-only inspection explains unsupported targets and retries a failed delivery', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'unsupported text target');
  const { path } = await savedProposal(page, seed);
  const gate = await responseGate(page, path, 'GET');
  try {
    await inspect(page);
    expect((await gate.captured()).status).toBe(200);
    await expect(area(page)).toContainText('Checking the original DOCX target…');
    await gate.abortDelivery();
    await expect(area(page).getByRole('alert')).toContainText('could not be checked');
  } finally {
    await gate.dispose();
  }
  await area(page).getByRole('button', { name: 'Retry target inspection', exact: true }).click();
  await expect(area(page)).toContainText('Target unavailable');
  await expect(area(page)).toContainText(
    'This source is text, so there is no original DOCX target to inspect.',
  );
});

test('revoked review lineage evicts inspection content before a late result is released', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedDocx(page, 'revoked DOCX inspection');
  const { path } = await savedProposal(page, seed);
  const gate = await responseGate(page, path, 'GET');
  try {
    await inspect(page);
    expect((await gate.captured()).status).toBe(200);
    await section(page, 'Files');
    await control.setSourceAccess(seed.matter.id, seed.documentId, false);
    await section(page, 'Reviews');
    const protectedText = [seed.detail.review.title, quote, replacement];
    await expectReviewEvicted(page, protectedText);
    const observed = await observeForbiddenReviewContent(page, [
      ...protectedText,
      'Passage located in the original DOCX',
    ]);
    await gate.release();
    await expectReviewEvicted(page, protectedText);
    expect(await observed()).toBe(false);
  } finally {
    await control.setSourceAccess(seed.matter.id, seed.documentId, true);
    await gate.dispose();
  }
});

test('an equally authorized account cannot inherit a late DOCX inspection', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedDocx(page, 'DOCX inspection account fence');
  const { path } = await savedProposal(page, seed);
  const gate = await responseGate(page, path, 'GET');
  try {
    await inspect(page);
    expect((await gate.captured()).status).toBe(200);
    const peer = await control.createPeerSession(seed.matter.id);
    await page.context().addCookies([
      {
        name: 'legal_local_session',
        value: peer.token,
        url: new URL(page.url()).origin,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const switched = page.waitForResponse(
      (item) => new URL(item.url()).pathname === '/api/session',
    );
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await contractResponse('session', await switched, 200)).principal.id).toBe(
      peer.principalId,
    );
    await expect(page.getByText('Synthetic browser peer solicitor', { exact: true })).toBeVisible();
    await expect(finding(page)).toBeVisible();
    await gate.release();
    await reviews(page).getByRole('button', { name: 'Edit proposals', exact: true }).click();
    await proposals(page)
      .getByRole('button', { name: 'Proposal for Notice wording', exact: true })
      .click();
    await expect(
      area(page).getByRole('button', { name: 'Inspect DOCX target', exact: true }),
    ).toBeEnabled();
    await expect(area(page)).not.toContainText('Passage located');
  } finally {
    await gate.dispose();
  }
});

test('an alternate OPC main part remains unsupported without changing original or extraction versions', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedDocx(page, 'alternate DOCX main part', {
    bytes: ownedUnsupportedPreviewDocx('alternate-main'),
    quote: docxQuote,
  });
  const before = (
    await get(page, 'document-response', `/matters/${seed.matter.id}/documents/${seed.documentId}`)
  ).document;
  const { proposal, version, path } = await savedProposal(page, seed);
  const response = page.waitForResponse((item) => new URL(item.url()).pathname === path);
  await inspect(page);
  const { inspection } = await contractResponse(
    'proposal-source-binding-response',
    await response,
    200,
  );
  expect(inspection.status).toBe('unsupported');
  if (inspection.status !== 'unsupported') throw new Error('Alternate main part must not resolve.');
  expect(inspection.reason).toBe('unsupported_target');
  expect(inspection.sourceSpan).toEqual(proposal.target);
  expect(inspection.proposalVersionId).toBe(version.id);
  expect(inspection.replacementSha256).toBe(version.replacementSha256);
  await expect(area(page)).toContainText('Target unavailable');
  await expect(area(page)).not.toContainText('Passage located');
  const after = (
    await get(page, 'document-response', `/matters/${seed.matter.id}/documents/${seed.documentId}`)
  ).document;
  expect(after.documentVersion).toEqual(before.documentVersion);
  expect(after.extractionVersion).toEqual(before.extractionVersion);
});
