import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';
import type { CandidateObservation } from '@open-legal-workbench/contracts';
import { contractResponse, get, type SeededReview } from './api.js';
import {
  candidatePath,
  openCandidate,
  seedCandidate,
  startCandidate,
  waitForCandidate,
} from './candidates.js';

export const comparison = (page: Page) =>
  page.getByRole('region', { name: 'Candidate comparison', exact: true });
export const observationForm = (page: Page) =>
  comparison(page).getByRole('form', { name: 'Candidate observation', exact: true });
export const observationHistory = (page: Page) =>
  comparison(page).getByRole('region', { name: 'Saved candidate observations', exact: true });
export const comparisonPath = (seed: SeededReview, runId: string) =>
  `${candidatePath(seed)}/${runId}/comparison`;
export const observationPath = (seed: SeededReview, runId: string) =>
  `${candidatePath(seed)}/${runId}/observations`;

/** Actual viewport evidence includes surrounding chrome and nested scroll clipping. */
export async function captureComparisonViewport(
  page: Page,
  target: Locator,
  label: string,
  width: number,
  block: 'start' | 'center' = 'start',
) {
  const directory = resolve(import.meta.dirname, '../../../.artifacts/candidate-comparison-review');
  await mkdir(directory, { recursive: true });
  await target.evaluate(
    (element, position) => element.scrollIntoView({ block: position, inline: 'nearest' }),
    block,
  );
  const geometry = await target.evaluate((element) => ({
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    documentWidth: document.documentElement.scrollWidth,
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
    x: element.getBoundingClientRect().x,
    y: element.getBoundingClientRect().y,
    width: element.getBoundingClientRect().width,
    height: element.getBoundingClientRect().height,
  }));
  expect(geometry.viewportWidth).toBe(width);
  expect(geometry.documentWidth).toBeLessThanOrEqual(width);
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth);
  expect(geometry.x).toBeGreaterThanOrEqual(0);
  expect(geometry.y).toBeGreaterThanOrEqual(0);
  expect(geometry.x + geometry.width).toBeLessThanOrEqual(width);
  await page.screenshot({ path: resolve(directory, `${width}-${label}.png`), fullPage: false });
  await writeFile(
    resolve(directory, `${width}-${label}-geometry.json`),
    `${JSON.stringify(geometry, null, 2)}\n`,
  );
}

export async function comparisonWorkspace(page: Page, seed: SeededReview, runId: string) {
  return (await get(page, 'candidate-comparison-workspace-response', comparisonPath(seed, runId)))
    .workspace;
}

export async function prepareComparison(page: Page, label: string) {
  const seed = await seedCandidate(page, label);
  await openCandidate(page, seed);
  const run = await startCandidate(page, seed);
  const inspection = await waitForCandidate(page, seed, run.id);
  await expect(comparison(page)).toContainText('Extracted text matches the proposed replacement.');
  return { seed, run, inspection, workspace: await comparisonWorkspace(page, seed, run.id) };
}

export async function draftObservation(
  page: Page,
  disposition: CandidateObservation['disposition'],
  notes: string,
) {
  await observationForm(page)
    .getByRole('radio', {
      name: disposition === 'matches-proposal' ? 'Matches proposal' : 'Needs attention',
      exact: true,
    })
    .check();
  await observationForm(page)
    .getByRole('textbox', { name: 'Candidate reviewer notes', exact: true })
    .fill(notes);
}

export async function saveObservation(page: Page, seed: SeededReview, runId: string) {
  const saved = page.waitForResponse(
    (item) =>
      new URL(item.url()).pathname === `/api${observationPath(seed, runId)}` &&
      item.request().method() === 'POST',
  );
  await observationForm(page)
    .getByRole('button', { name: 'Save observation', exact: true })
    .click();
  return (await contractResponse('candidate-observation-response', await saved, 200)).record;
}
