import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { contractResponse, get, post, reviewPath, seedReview } from './support/api.js';
import {
  candidateInspection,
  candidatePath,
  candidateReplacement,
  candidates,
  candidateWorkspace,
  openCandidate,
  saveCandidateProposal,
  seedCandidate,
  showCandidate,
  startCandidate,
  waitForCandidate,
} from './support/candidates.js';
import { responseGate } from './support/response-gate.js';
import { expectNoOverflow, finding, reviews, signIn } from './support/ui.js';

test('candidate preparation shows persisted progress, private unapproved inspection and history after reload', async ({
  page,
  control,
  surface,
}) => {
  await signIn(page);
  const seed = await seedCandidate(page, 'candidate progress and inspection');
  const original = (
    await get(page, 'document-response', `/matters/${seed.matter.id}/documents/${seed.documentId}`)
  ).document;
  await control.setCandidateClaimsPaused(true);
  await control.configureCandidateResponse(seed.matter.id, seed.detail.review.id, { hold: true });
  await openCandidate(page, seed);
  const run = await startCandidate(page, seed);
  expect(run.phase).toBe('queued');
  expect(run.proposalId).toBe(seed.proposal.id);
  expect(run.proposalContentVersion).toBe(1);
  await expect(candidates(page).getByRole('status')).toContainText('Queued');
  await control.setCandidateClaimsPaused(false);
  await expect.poll(() => control.candidateRequestCount(run.id)).toBe(1);
  await expect(candidates(page).getByRole('status')).toContainText('Preparing');
  await page.reload();
  await showCandidate(page);
  await expect(candidates(page).getByRole('status')).toContainText('Preparing');
  await control.releaseCandidateResponse(run.id);
  const inspection = await waitForCandidate(page, seed, run.id);
  await expect(
    candidates(page).getByRole('button', { name: 'Inspect candidate', exact: true }),
  ).toBeEnabled();
  await candidates(page).getByRole('button', { name: 'Inspect candidate', exact: true }).click();
  await expect(candidateInspection(page)).toContainText('Unapproved');
  await expect(
    candidateInspection(page).getByText(inspection.finalSha256, { exact: true }),
  ).toBeHidden();
  await candidateInspection(page).getByText('Validation details', { exact: true }).click();
  for (const hash of [
    inspection.manifestSha256,
    inspection.originalSha256,
    inspection.finalSha256,
    inspection.receiptSha256,
  ])
    await expect(candidateInspection(page).getByText(hash, { exact: true }).first()).toBeVisible();
  await expect(candidates(page).getByRole('button', { name: /approve|download/iu })).toHaveCount(0);
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expectNoOverflow(page);
    if (surface === 'built' && !process.env.CI) {
      const directory = resolve(
        import.meta.dirname,
        '../../.artifacts/browser-candidate-preparation',
      );
      await mkdir(directory, { recursive: true });
      await page.locator('.proposal-comparison').evaluate((element) => {
        element.scrollIntoView({ block: 'start', inline: 'nearest' });
      });
      await page.screenshot({ path: resolve(directory, `${width}-workspace.png`), fullPage: true });
      await candidates(page).evaluate((element) => {
        element.scrollIntoView({ block: 'start', inline: 'nearest' });
      });
      const geometry = await candidates(page).evaluate((element) => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        panelWidth: element.clientWidth,
        panelScrollWidth: element.scrollWidth,
      }));
      expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewportWidth);
      expect(geometry.panelScrollWidth).toBeLessThanOrEqual(geometry.panelWidth);
      const buttons = [];
      for (const name of ['Prepare candidate', 'Inspect candidate']) {
        const bounds = await candidates(page)
          .getByRole('button', { name, exact: true })
          .boundingBox();
        expect(bounds).not.toBeNull();
        if (!bounds) throw new Error('The candidate action has no rendered bounds.');
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.y).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(geometry.viewportWidth);
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(geometry.viewportHeight);
        buttons.push({ name, ...bounds });
      }
      await writeFile(
        resolve(directory, `${width}-geometry.json`),
        `${JSON.stringify({ ...geometry, buttons }, null, 2)}\n`,
      );
      await page.screenshot({
        path: resolve(directory, `${width}-inspection.png`),
        fullPage: true,
      });
    }
  }
  const after = (
    await get(page, 'document-response', `/matters/${seed.matter.id}/documents/${seed.documentId}`)
  ).document;
  expect(after.documentVersion).toEqual(original.documentVersion);
  expect(after.extractionVersion).toEqual(original.extractionVersion);
  const proposal = (
    await get(page, 'edit-proposal-workspace-response', `${reviewPath(seed)}/edit-proposals`)
  ).workspace;
  expect(proposal.versions).toEqual([seed.version]);
  expect(proposal.decisions).toEqual([]);
  expect(await control.candidateRequestCount(run.id)).toBe(1);
  await page.reload();
  await showCandidate(page);
  await expect(
    candidates(page).getByRole('button', { name: 'Inspect candidate', exact: true }),
  ).toBeEnabled();
  expect((await candidateWorkspace(page, seed)).runs.map((item) => item.id)).toEqual([run.id]);
});

test('unknown preparation delivery replays the exact operation and cancellation blocks late publication', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedCandidate(page, 'candidate unknown delivery cancellation');
  await control.configureCandidateResponse(seed.matter.id, seed.detail.review.id, { hold: true });
  await openCandidate(page, seed);
  const bodies: unknown[] = [];
  page.on('request', (request) => {
    if (
      new URL(request.url()).pathname === `/api${candidatePath(seed)}` &&
      request.method() === 'POST'
    )
      bodies.push(request.postDataJSON());
  });
  const gate = await responseGate(page, `/api${candidatePath(seed)}`, 'POST');
  let runId: string;
  try {
    await candidates(page).getByRole('button', { name: 'Prepare candidate', exact: true }).click();
    const captured = await gate.captured();
    expect(captured.status).toBe(202);
    const committed = parseContract('candidate-run-response', captured.body).run;
    runId = committed.id;
    // Parent access checks temporarily conceal proposals. The operation identity must survive.
    const rechecked = page.waitForResponse(
      (item) => new URL(item.url()).pathname === '/api/session',
    );
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await rechecked).status()).toBe(200);
    await gate.abortDelivery();
    await expect(candidates(page)).toContainText('outcome is unconfirmed');
    await reviews(page).getByRole('button', { name: 'Findings', exact: true }).click();
    await finding(page).getByRole('button', { name: 'Propose edit', exact: true }).click();
    await expect(
      candidates(page).getByRole('button', { name: 'Retry saved preparation', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Replacement text', exact: true })).toHaveCount(
      0,
    );
    await expect(
      page.getByRole('region', { name: 'Proposed replacement', exact: true }),
    ).toContainText(candidateReplacement);
    const replayed = page.waitForResponse(
      (item) =>
        new URL(item.url()).pathname === `/api${candidatePath(seed)}` &&
        item.request().method() === 'POST',
    );
    await candidates(page)
      .getByRole('button', { name: 'Retry saved preparation', exact: true })
      .click();
    expect((await contractResponse('candidate-run-response', await replayed, 202)).run.id).toBe(
      runId,
    );
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
    const input = parseContract('prepare-candidate-input', bodies[0]);
    expect(input).toEqual({
      operationId: input.operationId,
      proposalId: seed.proposal.id,
      proposalContentVersion: seed.version.contentVersion,
      expectedReviewRevision: seed.detail.review.revision,
      inputSetSha256: seed.detail.review.inputSetSha256,
      documentVersionId: seed.span.documentVersionId,
      documentContentSha256: seed.span.documentContentSha256,
      extractionVersionId: seed.span.extractionVersionId,
      extractionTextSha256: seed.span.extractionTextSha256,
      replacementSha256: seed.version.replacementSha256,
    });
  } finally {
    await gate.dispose();
  }
  await expect.poll(() => control.candidateRequestCount(runId)).toBe(1);
  const cancelPath = `/api${candidatePath(seed)}/${runId}/cancel`;
  const cancellationGate = await responseGate(page, cancelPath, 'POST');
  try {
    await candidates(page).getByRole('button', { name: 'Cancel preparation', exact: true }).click();
    const captured = await cancellationGate.captured();
    expect(captured.status).toBe(200);
    expect(parseContract('candidate-run-response', captured.body).run.status).toBe('cancelled');
    await cancellationGate.abortDelivery();
    await expect(
      candidates(page).getByRole('button', { name: 'Retry cancellation', exact: true }),
    ).toBeVisible();
    const cancellation = page.waitForResponse(
      (item) => new URL(item.url()).pathname === cancelPath && item.request().method() === 'POST',
    );
    await candidates(page).getByRole('button', { name: 'Retry cancellation', exact: true }).click();
    const cancelled = (await contractResponse('candidate-run-response', await cancellation, 200))
      .run;
    expect(cancelled.id).toBe(runId);
    expect(cancelled.status).toBe('cancelled');
  } finally {
    await cancellationGate.dispose();
  }
  await control.releaseCandidateResponse(runId);
  await expect(candidates(page).getByRole('status')).toContainText('Cancelled');
  await expect(
    candidates(page).getByRole('button', { name: 'Inspect candidate', exact: true }),
  ).toHaveCount(0);
  const workspace = await candidateWorkspace(page, seed);
  expect(workspace.runs).toHaveLength(1);
  expect(workspace.runs[0]?.candidateId).toBeUndefined();
  expect(workspace.runs[0]?.status).toBe('cancelled');
});

test('text sources and historical proposal versions cannot enqueue candidate preparation', async ({
  page,
}) => {
  await signIn(page);
  const text = await saveCandidateProposal(page, await seedReview(page, 'candidate text refusal'));
  await openCandidate(page, text);
  await candidates(page).getByRole('button', { name: 'Prepare candidate', exact: true }).click();
  await expect(candidates(page)).toContainText('DOCX');
  expect((await candidateWorkspace(page, text)).runs).toEqual([]);
  const unsupported = await seedCandidate(page, 'candidate unsupported DOCX target', true);
  await openCandidate(page, unsupported);
  await candidates(page).getByRole('button', { name: 'Prepare candidate', exact: true }).click();
  await expect(candidates(page)).toContainText('target');
  expect((await candidateWorkspace(page, unsupported)).runs).toEqual([]);
  const seed = await seedCandidate(page, 'candidate historical refusal');
  await post(
    page,
    'edit-proposal-mutation-response',
    `${reviewPath(seed)}/edit-proposals/${seed.proposal.id}/versions`,
    {
      operationId: randomUUID(),
      expectedRevision: seed.detail.review.revision,
      expectedContentVersion: 1,
      replacementText: `${candidateReplacement} Owned newer version.`,
      rationale: 'Owned current-version fence.',
    },
  );
  await openCandidate(page, seed);
  await page.getByRole('combobox', { name: 'Proposal version', exact: true }).selectOption('1');
  await expect(
    candidates(page).getByRole('button', { name: 'Prepare candidate', exact: true }),
  ).toBeDisabled();
  expect((await candidateWorkspace(page, seed)).runs).toEqual([]);
});

test('schema-valid inspection for a different candidate is refused without displaying its metadata', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedCandidate(page, 'candidate inspection binding refusal');
  await openCandidate(page, seed);
  const run = await startCandidate(page, seed);
  await waitForCandidate(page, seed, run.id);
  const marker = 'b'.repeat(64);
  const path = `/api${candidatePath(seed)}/${run.id}/inspection`;
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const upstream = await route.fetch();
      try {
        const response = parseContract('candidate-inspection-response', await upstream.json());
        response.candidate.candidateId = randomUUID();
        response.candidate.finalSha256 = marker;
        parseContract('candidate-inspection-response', response);
        await route.fulfill({ response: upstream, json: response });
      } finally {
        await upstream.dispose();
      }
    },
  );
  await candidates(page).getByRole('button', { name: 'Inspect candidate', exact: true }).click();
  await expect(candidates(page).getByRole('alert')).toContainText('does not match this proposal');
  await expect(candidateInspection(page)).toHaveCount(0);
  expect(await reviews(page).textContent()).not.toContain(marker);
});

test('a schema-valid impossible preparation phase is refused before enabling candidate actions', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedCandidate(page, 'candidate lifecycle response refusal');
  await control.setCandidateClaimsPaused(true);
  await openCandidate(page, seed);
  const run = await startCandidate(page, seed);
  expect(run.status).toBe('queued');
  const path = `/api${candidatePath(seed)}/workspace`;
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const upstream = await route.fetch();
      try {
        const response = parseContract('candidate-workspace-response', await upstream.json());
        const selected = response.workspace.runs.find((item) => item.id === run.id);
        if (!selected) throw new Error('The real persisted preparation is missing.');
        selected.phase = 'committed';
        parseContract('candidate-workspace-response', response);
        await route.fulfill({ response: upstream, json: response });
      } finally {
        await upstream.dispose();
      }
    },
  );
  await page.reload();
  await showCandidate(page);
  await expect(candidates(page).getByRole('alert')).toContainText('does not match this proposal');
  await expect(
    candidates(page).getByRole('button', { name: 'Inspect candidate', exact: true }),
  ).toHaveCount(0);
  expect((await candidateWorkspace(page, seed)).runs[0]?.phase).toBe('queued');
});

test('a candidate committed before cancellation stays ready and unapproved', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedCandidate(page, 'candidate completion cancellation race');
  await control.configureCandidateResponse(seed.matter.id, seed.detail.review.id, { hold: true });
  await openCandidate(page, seed);
  const run = await startCandidate(page, seed);
  await expect.poll(() => control.candidateRequestCount(run.id)).toBe(1);
  let captured = false;
  let deliver: () => void = () => {};
  const delivery = new Promise<void>((resolve) => {
    deliver = resolve;
  });
  const path = `/api${candidatePath(seed)}/${run.id}/cancel`;
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      captured = true;
      await delivery;
      await route.continue();
    },
  );
  try {
    const acknowledged = page.waitForResponse(
      (item) => new URL(item.url()).pathname === path && item.request().method() === 'POST',
    );
    await candidates(page).getByRole('button', { name: 'Cancel preparation', exact: true }).click();
    await expect.poll(() => captured).toBe(true);
    await control.releaseCandidateResponse(run.id);
    await waitForCandidate(page, seed, run.id);
    deliver();
    expect((await acknowledged).status()).toBe(409);
    await expect(candidates(page)).toContainText('finished before cancellation');
    await candidates(page).getByRole('button', { name: 'Inspect candidate', exact: true }).click();
    await expect(candidateInspection(page)).toContainText('Unapproved');
  } finally {
    deliver();
  }
});

test('a failed preparation remains in history and reload resumes the latest successful request', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedCandidate(page, 'candidate failed and newer history');
  await control.configureCandidateResponse(seed.matter.id, seed.detail.review.id, {
    mode: 'failure',
  });
  await openCandidate(page, seed);
  const failed = await startCandidate(page, seed);
  await expect
    .poll(
      async () =>
        (await get(page, 'candidate-run-response', `${candidatePath(seed)}/${failed.id}`)).run
          .status,
    )
    .toBe('failed');
  await expect(candidates(page).getByRole('status')).toContainText('Failed');
  const succeeded = await startCandidate(page, seed);
  expect(succeeded.id).not.toBe(failed.id);
  await waitForCandidate(page, seed, succeeded.id);
  await page.reload();
  await showCandidate(page);
  await expect(candidates(page).getByRole('status')).toContainText('Candidate ready');
  await candidates(page)
    .getByText(/^Preparation history/u)
    .click();
  await candidates(page).getByRole('button', { name: 'View preparation 1', exact: true }).click();
  await expect(candidates(page).getByRole('status')).toContainText('Failed');
  await expect(
    candidates(page).getByRole('button', { name: 'Inspect candidate', exact: true }),
  ).toHaveCount(0);
  await candidates(page).getByRole('button', { name: 'View preparation 2', exact: true }).click();
  await candidates(page).getByRole('button', { name: 'Inspect candidate', exact: true }).click();
  await expect(candidateInspection(page)).toContainText('Unapproved');
  expect((await candidateWorkspace(page, seed)).runs.map((item) => item.id)).toEqual([
    failed.id,
    succeeded.id,
  ]);
  expect(await control.candidateRequestCount(failed.id)).toBe(1);
  expect(await control.candidateRequestCount(succeeded.id)).toBe(1);
});
