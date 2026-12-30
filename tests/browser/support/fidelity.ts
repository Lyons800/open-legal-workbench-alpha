import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { createMatter, docxFilename, get, uploadDocx } from './api.js';
import { showSource } from './ui.js';

export interface FidelitySource {
  matterId: string;
  documentId: string;
  filename: string;
}

export const fidelity = (page: Page) =>
  page.getByRole('region', { name: 'Extraction fidelity review', exact: true });

export const fidelityPath = (source: FidelitySource) =>
  `/matters/${source.matterId}/documents/${source.documentId}`;

export async function seedFidelity(
  page: Page,
  label: string,
  fixture = '01-plain.docx',
): Promise<FidelitySource> {
  const matter = await createMatter(page, label);
  return {
    matterId: matter.id,
    documentId: await uploadDocx(page, matter.id, docxFilename, fixture),
    filename: docxFilename,
  };
}

export async function openFidelity(page: Page, source: FidelitySource): Promise<void> {
  await page.goto(`/?matter=${source.matterId}`);
  await showSource(page, source.filename);
  await page.getByRole('button', { name: 'Compare original', exact: true }).click();
  await expect(fidelity(page)).toBeVisible();
}

export async function fidelityWorkspace(page: Page, source: FidelitySource) {
  return get(page, 'fidelity-workspace', `${fidelityPath(source)}/fidelity`);
}

const dimensions = [
  'Body and Unicode',
  'Reading order and tables',
  'Numbering and cross-references',
  'Fields',
  'Revisions and moves',
  'Headers and footers',
  'Footnotes and endnotes',
  'Comments',
  'Drawings and text boxes',
  'Hidden and alternate content',
  'Source role',
] as const;

export async function completeScopedReview(page: Page): Promise<void> {
  const workspace = fidelity(page);
  await workspace
    .getByRole('textbox', { name: 'Comparison scope', exact: true })
    .fill(
      'Owned browser comparison of this synthetic source, including the body and declared document stories.',
    );
  await workspace
    .getByRole('combobox', { name: 'Intended revision state', exact: true })
    .selectOption('insertions-included-deletions-omitted');
  await workspace
    .getByRole('combobox', { name: 'Completion', exact: true })
    .selectOption('complete');
  await workspace
    .getByRole('combobox', { name: 'Coverage', exact: true })
    .selectOption('whole-source');
  for (const dimension of dimensions) {
    await workspace
      .getByRole('combobox', { name: `${dimension} result`, exact: true })
      .selectOption('matches-for-scope');
    await workspace
      .getByRole('textbox', { name: `${dimension} reason`, exact: true })
      .fill('Owned synthetic reviewer observation for this declared comparison scope.');
  }
  for (const name of [
    'I opened the original DOCX preview',
    'I read the extracted text',
    'I reviewed the extraction notes',
    'I compared this exact original and extraction',
    'I understand the browser preview limitations',
  ])
    await workspace.getByRole('checkbox', { name, exact: true }).check();
}
