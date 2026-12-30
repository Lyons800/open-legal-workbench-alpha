import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test, expect } from './fixtures.js';
import { get, post, reviewPath } from './support/api.js';
import {
  comparison,
  captureComparisonViewport,
  comparisonPath,
  comparisonWorkspace,
  draftObservation,
  observationForm,
  observationHistory,
  prepareComparison,
  saveObservation,
} from './support/candidate-comparisons.js';
import {
  candidateReplacement,
  candidates,
  openCandidate,
  seedCandidate,
  showCandidate,
  startCandidate,
  waitForCandidate,
} from './support/candidates.js';
import { expectNoOverflow, signIn } from './support/ui.js';

test('independent candidate text comparison saves an attributed exact-version observation and survives reload', async ({
  page,
  control,
  surface,
}) => {
  await signIn(page);
  const { seed, run, inspection, workspace } = await prepareComparison(
    page,
    'candidate comparison saved observation',
  );
  const expected = workspace.comparison;
  expect(expected.binding.finalSha256).toBe(inspection.finalSha256);
  expect(expected.binding.candidateId).toBe(inspection.candidateId);
  expect(expected.binding.proposalVersionId).toBe(seed.version.id);
  expect(expected.binding.proposalContentVersion).toBe(1);
  expect(expected.originalPassage).toBe(seed.span.quote);
  expect(expected.replacementText).toBe(candidateReplacement);
  await expect(
    comparison(page).getByRole('region', { name: 'Comparison original passage', exact: true }),
  ).toContainText(seed.span.quote);
  await expect(
    comparison(page).getByRole('region', { name: 'Comparison proposed replacement', exact: true }),
  ).toContainText(candidateReplacement);
  await expect(
    comparison(page).getByLabel('Extracted prepared document', { exact: true }),
  ).toHaveText(expected.observedText);
  await expect(comparison(page).getByRole('button', { name: /approve|download/iu })).toHaveCount(0);
  const notes =
    'Owned reviewer compared the complete extracted text against the exact replacement.';
  await draftObservation(page, 'matches-proposal', notes);
  const record = await saveObservation(page, seed, run.id);
  expect(record.createdBy).toBe(control.principalId);
  expect(record.createdByName).toBeTruthy();
  expect(record.binding).toEqual(expected.binding);
  expect(record.scope).toBe('normalized-text-only');
  expect(record.approval).toBe('unapproved');
  await expect(observationHistory(page)).toContainText(notes);
  await expect(observationHistory(page)).toContainText(`${record.createdByName} · You`);
  await page.reload();
  await showCandidate(page);
  await expect(observationHistory(page)).toContainText(notes);
  const restored = await comparisonWorkspace(page, seed, run.id);
  expect(restored.comparison).toEqual(expected);
  expect(restored.observations).toEqual([record]);
  expect(await control.candidateRequestCount(run.id)).toBe(1);
  if (surface === 'built' && !process.env.CI) {
    const directory = resolve(import.meta.dirname, '../../.artifacts/candidate-comparison-review');
    await mkdir(directory, { recursive: true });
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await expectNoOverflow(page);
      const captures = [
        [
          'comparison',
          comparison(page).getByRole('heading', { name: 'Compare prepared text', exact: true }),
        ],
        ['observation', observationForm(page)],
        ['history', observationHistory(page)],
      ] as const;
      const geometry = [];
      for (const [name, locator] of captures) {
        await locator.evaluate((element) =>
          element.scrollIntoView({ block: 'start', inline: 'nearest' }),
        );
        const measured = await locator.evaluate((element) => ({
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
        expect(measured.documentWidth).toBeLessThanOrEqual(measured.viewportWidth);
        expect(measured.scrollWidth).toBeLessThanOrEqual(measured.clientWidth);
        expect(measured.x).toBeGreaterThanOrEqual(0);
        expect(measured.y).toBeGreaterThanOrEqual(0);
        expect(measured.x + measured.width).toBeLessThanOrEqual(measured.viewportWidth);
        geometry.push({ name, ...measured });
        await page.screenshot({
          path: resolve(directory, `${width}-${name}.png`),
          fullPage: false,
        });
      }
      for (const [name, summary] of [
        ['provenance', comparison(page).getByText('Exact comparison binding', { exact: true })],
        ['binding', observationHistory(page).getByText('Observation binding', { exact: true })],
      ] as const) {
        await summary.click();
        await captureComparisonViewport(page, summary.locator('..'), name, width);
        await summary.click();
      }
      await writeFile(
        resolve(directory, `${width}-geometry.json`),
        `${JSON.stringify(geometry, null, 2)}\n`,
      );
    }
  }
});

test('whole-text mismatches require attention notes and retain independent extraction warnings', async ({
  page,
  control,
}) => {
  await signIn(page);
  for (const mode of ['difference', 'warnings'] as const) {
    const seed = await seedCandidate(page, `candidate comparison ${mode}`);
    await control.configureCandidateResponse(seed.matter.id, seed.detail.review.id, { mode });
    await openCandidate(page, seed);
    const run = await startCandidate(page, seed);
    await waitForCandidate(page, seed, run.id);
    const workspace = await comparisonWorkspace(page, seed, run.id);
    if (mode === 'difference') {
      expect(workspace.comparison.textMatches).toBe(false);
      await expect(comparison(page)).toContainText(
        'Extracted text differs from the expected replacement.',
      );
      await expect(
        observationForm(page).getByRole('radio', { name: 'Matches proposal', exact: true }),
      ).toBeDisabled();
      await observationForm(page)
        .getByRole('radio', { name: 'Needs attention', exact: true })
        .check();
      await expect(
        observationForm(page).getByRole('button', { name: 'Save observation', exact: true }),
      ).toBeDisabled();
      await observationForm(page)
        .getByRole('textbox', { name: 'Candidate reviewer notes', exact: true })
        .fill('  ');
      await expect(
        observationForm(page).getByRole('button', { name: 'Save observation', exact: true }),
      ).toBeDisabled();
      await draftObservation(
        page,
        'needs-attention',
        'The independent extraction contains an unexpected change outside the selected passage.',
      );
      const record = await saveObservation(page, seed, run.id);
      expect(record.disposition).toBe('needs-attention');
      expect(record.binding).toEqual(workspace.comparison.binding);
      await expect(observationHistory(page)).toContainText(record.notes);
    } else {
      expect(workspace.comparison.observedWarnings).toContain('HEADERS_AND_FOOTERS_OMITTED');
      await expect(comparison(page)).toContainText(
        'Headers and footers are not included in this extraction.',
      );
      const warning = comparison(page)
        .getByRole('listitem')
        .filter({ hasText: 'Headers and footers are not included in this extraction.' });
      await expect(warning).toContainText('Prepared document');
      await expect(comparison(page)).toContainText(
        'Formatting and Word appearance are not verified.',
      );
    }
  }
});

test('malformed retained candidate bytes refuse comparison safely without inventing a successful extraction', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedCandidate(page, 'candidate malformed independent extraction');
  await control.configureCandidateResponse(seed.matter.id, seed.detail.review.id, {
    mode: 'malformed',
  });
  await openCandidate(page, seed);
  const run = await startCandidate(page, seed);
  await waitForCandidate(page, seed, run.id);
  await expect(comparison(page).getByRole('alert')).toContainText(
    'Candidate comparison is unavailable.',
  );
  await expect(observationForm(page)).toHaveCount(0);
  const unavailable = await page.request.get(`/api${comparisonPath(seed, run.id)}`);
  try {
    expect(unavailable.status()).toBe(503);
    const body: unknown = await unavailable.json();
    expect(JSON.stringify(body)).not.toMatch(
      /Traceback|word\/document.xml|Owned malformed|\.local|\/tmp/iu,
    );
  } finally {
    await unavailable.dispose();
  }
});

test('historical candidate observations stay on their exact proposal version and do not transfer to a newer candidate', async ({
  page,
}) => {
  await signIn(page);
  const {
    seed,
    run: original,
    workspace,
  } = await prepareComparison(page, 'candidate comparison historical version');
  const note = 'Owned observation for proposal version one only.';
  await draftObservation(page, 'matches-proposal', note);
  const originalRecord = await saveObservation(page, seed, original.id);
  await expect(observationHistory(page)).toContainText(note);
  const proposals = (
    await get(page, 'edit-proposal-workspace-response', `${reviewPath(seed)}/edit-proposals`)
  ).workspace;
  const changed = await post(
    page,
    'edit-proposal-mutation-response',
    `${reviewPath(seed)}/edit-proposals/${seed.proposal.id}/versions`,
    {
      operationId: randomUUID(),
      expectedRevision: proposals.review.revision,
      expectedContentVersion: 1,
      replacementText: 'The notice period is 90 days.',
      rationale: 'Owned distinct comparison version.',
    },
  );
  seed.detail.review = changed.workspace.review;
  await page.reload();
  await showCandidate(page);
  await expect(page.getByRole('combobox', { name: 'Proposal version', exact: true })).toHaveValue(
    '2',
  );
  await expect(comparison(page)).toHaveCount(0);
  const newer = await startCandidate(page, seed);
  await waitForCandidate(page, seed, newer.id);
  await expect(comparison(page)).toContainText('Proposal version 2.');
  await expect(observationHistory(page)).toContainText(
    'No observations for this exact comparison yet.',
  );
  await expect(observationHistory(page)).not.toContainText(note);
  const newerWorkspace = await comparisonWorkspace(page, seed, newer.id);
  expect(newerWorkspace.comparison.binding.finalSha256).not.toBe(
    workspace.comparison.binding.finalSha256,
  );
  expect(newerWorkspace.observations).toEqual([]);
  await page.getByRole('combobox', { name: 'Proposal version', exact: true }).selectOption('1');
  await expect(observationHistory(page)).toContainText(note);
  await draftObservation(
    page,
    'needs-attention',
    'A later human note remains bound to the historical candidate.',
  );
  const historicalRecord = await saveObservation(page, seed, original.id);
  expect(historicalRecord.binding).toEqual(originalRecord.binding);
  expect((await comparisonWorkspace(page, seed, original.id)).observations).toHaveLength(2);
  expect((await comparisonWorkspace(page, seed, newer.id)).observations).toEqual([]);
  await expect(
    candidates(page).getByRole('button', { name: 'Prepare candidate', exact: true }),
  ).toBeDisabled();
});
