import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { createMatter } from './support/api.js';
import { signIn } from './support/ui.js';

test('a PDF needs explicit confirmation before conversion, and only the text copy enters the queue', async ({
  page,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'Optional PDF import');
  const file = {
    name: 'Draft.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-synthetic'),
  };
  const text = 'Notice requires 14 days.\n';
  const base = { schemaVersion: 2, profile: 'mixed-docx-txt-pdf-v1' };
  let conversions = 0;
  let uploads = 0;
  // This fixture checks the browser protocol. The packaged converter has a separate corpus test.
  await page.route('**/api/local-workspace', (route) =>
    route.fulfill({ json: { mixed: true, processor: null } }),
  );
  await page.route('**/api/document-capabilities-v2', (route) =>
    route.fulfill({
      json: {
        ...base,
        legacy: { available: true, maxInputBytes: 5242880 },
        pdf: { available: false, reason: 'runtime-unconfigured' },
      },
    }),
  );
  await page.route('**/api/preview/pdf-text-v1', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ status: 204 });
    conversions++;
    expect(route.request().postDataBuffer()).toEqual(file.buffer);
    return route.fulfill({ contentType: 'text/plain; charset=utf-8', body: text });
  });
  await page.route('**/api/matters/*/documents-v2', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: { ...base, matterId: matter.id, documents: [], nextCursor: null },
      });
    uploads++;
    const input = parseContract(
      'upload-document-input-v2',
      route.request().postDataJSON() as unknown,
    );
    expect(input).toMatchObject({
      intakeProfile: 'docx-txt-intake-v1',
      filename: 'Draft (PDF text copy).txt',
      mediaType: 'text/plain',
      contentBase64: Buffer.from(text).toString('base64'),
    });
    return route.fulfill({ status: 422, json: { error: 'Synthetic refusal' } });
  });
  await page.goto('/?matter=' + matter.id);
  const input = page.getByLabel('Add source files');
  await expect(page.getByRole('button', { name: 'Upload files' })).toBeEnabled();
  await input.setInputFiles(file);
  const dialog = page.getByRole('dialog', { name: 'Import a text copy?' });
  await expect(dialog).toContainText('Draft.pdf');
  await dialog.getByRole('button', { name: 'Skip PDF' }).click();
  await expect(page.getByRole('button', { name: 'Upload files' })).toBeEnabled();
  expect([conversions, uploads]).toEqual([0, 0]);
  await input.setInputFiles(file);
  await dialog.getByRole('button', { name: 'Convert and import' }).click();
  await expect(page.getByRole('alert')).toContainText('Synthetic refusal');
  expect([conversions, uploads]).toEqual([1, 1]);
});
