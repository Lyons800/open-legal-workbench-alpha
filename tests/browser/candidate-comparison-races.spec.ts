import { randomUUID } from 'node:crypto';
import { candidateComparisonHashPayload, parseContract } from '@open-legal-workbench/contracts';
import { createHash } from 'node:crypto';
import { test, expect } from './fixtures.js';
import { contractResponse } from './support/api.js';
import {
  comparison,
  captureComparisonViewport,
  comparisonPath,
  comparisonWorkspace,
  draftObservation,
  observationForm,
  observationHistory,
  observationPath,
  prepareComparison,
} from './support/candidate-comparisons.js';
import {
  candidates,
  showCandidate,
  startCandidate,
  waitForCandidate,
} from './support/candidates.js';
import { responseGate } from './support/response-gate.js';
import {
  expectReviewEvicted,
  finding,
  observeForbiddenReviewContent,
  reviews,
  section,
  signIn,
} from './support/ui.js';

test('an unknown observation save retries its exact intent once and locks proposal and preparation entry points', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const { seed } = await prepareComparison(page, 'candidate observation unknown acknowledgement');
  const run = await startCandidate(page, seed);
  await waitForCandidate(page, seed, run.id);
  await expect(comparison(page)).toContainText('Extracted text matches the proposed replacement.');
  const note = 'Owned exact observation with an intentionally lost delivery acknowledgement.';
  await draftObservation(page, 'matches-proposal', note);
  const path = `/api${observationPath(seed, run.id)}`;
  const bodies: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === path && request.method() === 'POST')
      bodies.push(request.postDataJSON());
  });
  const gate = await responseGate(page, path, 'POST');
  try {
    await observationForm(page)
      .getByRole('button', { name: 'Save observation', exact: true })
      .click();
    const captured = await gate.captured();
    expect(captured.status).toBe(200);
    const committed = parseContract('candidate-observation-response', captured.body).record;
    await gate.abortDelivery();
    await expect(
      comparison(page).getByRole('button', { name: 'Retry saved observation', exact: true }),
    ).toBeVisible();
    if (surface === 'built' && !process.env.CI) {
      await page.setViewportSize({ width: 390, height: 1000 });
      const retry = comparison(page).getByRole('button', {
        name: 'Retry saved observation',
        exact: true,
      });
      await captureComparisonViewport(page, retry, 'retry', 390, 'center');
      await expect(retry).toBeInViewport();
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
    await expect(
      candidates(page).getByRole('button', { name: 'Prepare candidate', exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole('combobox', { name: 'Proposal version', exact: true }),
    ).toBeDisabled();
    await candidates(page)
      .getByText(/^Preparation history/u)
      .click();
    await expect(
      candidates(page).getByRole('button', { name: 'View preparation 1', exact: true }),
    ).toBeDisabled();
    await reviews(page).getByRole('button', { name: 'Findings', exact: true }).click();
    await finding(page).getByRole('button', { name: 'Propose edit', exact: true }).click();
    await expect(
      comparison(page).getByRole('button', { name: 'Retry saved observation', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Replacement text', exact: true })).toHaveCount(
      0,
    );
    const replayed = page.waitForResponse(
      (item) => new URL(item.url()).pathname === path && item.request().method() === 'POST',
    );
    await comparison(page)
      .getByRole('button', { name: 'Retry saved observation', exact: true })
      .click();
    const record = (await contractResponse('candidate-observation-response', await replayed, 200))
      .record;
    expect(record).toEqual(committed);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
    const input = parseContract('create-candidate-observation-input', bodies[0]);
    expect(input.binding).toEqual(committed.binding);
    expect(input.notes).toBe(note);
    expect(input.operationId).toBe(committed.operationId);
    await expect(observationHistory(page)).toContainText(note);
    expect((await comparisonWorkspace(page, seed, run.id)).observations).toEqual([committed]);
    await expect(
      comparison(page).getByRole('button', { name: 'Retry saved observation', exact: true }),
    ).toHaveCount(0);
  } finally {
    await gate.dispose();
  }
});

test('known observation acknowledgements reconcile after focus and hidden Activity without retaining retry instructions', async ({
  page,
}) => {
  await signIn(page);
  for (const hidden of [false, true]) {
    const { seed, run } = await prepareComparison(
      page,
      `candidate observation known ${hidden ? 'hidden' : 'focus'}`,
    );
    const note = `Owned known acknowledgement ${hidden ? 'hidden' : 'focused'} observation.`;
    await draftObservation(page, 'matches-proposal', note);
    const path = `/api${observationPath(seed, run.id)}`;
    const gate = await responseGate(page, path, 'POST');
    try {
      await observationForm(page)
        .getByRole('button', { name: 'Save observation', exact: true })
        .click();
      const captured = await gate.captured();
      expect(captured.status).toBe(200);
      const record = parseContract('candidate-observation-response', captured.body).record;
      const focused = page.waitForResponse(
        (item) => new URL(item.url()).pathname === `/api${comparisonPath(seed, run.id)}`,
      );
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      expect((await focused).status()).toBe(200);
      if (hidden) await section(page, 'Files');
      const acknowledged = page.waitForResponse(
        (item) => new URL(item.url()).pathname === path && item.request().method() === 'POST',
      );
      await gate.release();
      await (await acknowledged).finished();
      if (hidden) {
        await section(page, 'Reviews');
        await showCandidate(page);
      }
      await expect(observationHistory(page)).toContainText(note);
      await expect(comparison(page)).not.toContainText('save outcome is unconfirmed');
      await expect(
        comparison(page).getByRole('button', { name: 'Retry saved observation', exact: true }),
      ).toHaveCount(0);
      await expect(
        observationForm(page).getByRole('textbox', {
          name: 'Candidate reviewer notes',
          exact: true,
        }),
      ).toHaveValue('');
      expect((await comparisonWorkspace(page, seed, run.id)).observations).toEqual([record]);
    } finally {
      await gate.dispose();
    }
  }
});

test('uncited source revocation evicts comparison text and observations before a delayed read is released', async ({
  page,
  control,
}) => {
  await signIn(page);
  const { seed, run, workspace } = await prepareComparison(
    page,
    'candidate comparison uncited revocation',
  );
  const path = `/api${comparisonPath(seed, run.id)}`;
  const gate = await responseGate(page, path, 'GET');
  try {
    await comparison(page).getByRole('button', { name: 'Refresh comparison', exact: true }).click();
    expect((await gate.captured()).status).toBe(200);
    await section(page, 'Files');
    await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, false);
    await section(page, 'Reviews');
    const protectedText = [
      seed.detail.review.title,
      workspace.comparison.originalPassage,
      workspace.comparison.replacementText,
      workspace.comparison.binding.finalSha256,
    ];
    await expectReviewEvicted(page, protectedText);
    const observed = await observeForbiddenReviewContent(page, protectedText);
    await gate.release();
    await expectReviewEvicted(page, protectedText);
    expect(await observed()).toBe(false);
    const denied = await page.request.get(path);
    try {
      expect(denied.status()).toBe(404);
    } finally {
      await denied.dispose();
    }
  } finally {
    await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, true);
    await gate.dispose();
  }
});

test('a changed authenticated principal cannot inherit an unsaved comparison draft or late acknowledgement controls', async ({
  page,
  control,
}) => {
  await signIn(page);
  const { seed, run } = await prepareComparison(page, 'candidate observation identity fence');
  const note = 'Owned observation remains attributed to the original authenticated reviewer.';
  await draftObservation(page, 'matches-proposal', note);
  const path = `/api${observationPath(seed, run.id)}`;
  const gate = await responseGate(page, path, 'POST');
  try {
    await observationForm(page)
      .getByRole('button', { name: 'Save observation', exact: true })
      .click();
    const captured = await gate.captured();
    expect(captured.status).toBe(200);
    const record = parseContract('candidate-observation-response', captured.body).record;
    expect(record.createdBy).toBe(control.principalId);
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
    const session = page.waitForResponse((item) => new URL(item.url()).pathname === '/api/session');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await contractResponse('session', await session, 200)).principal.id).toBe(
      peer.principalId,
    );
    await expect(page.getByText('Synthetic browser peer solicitor', { exact: true })).toBeVisible();
    await showCandidate(page);
    await expect(observationHistory(page)).toContainText(note);
    await expect(observationHistory(page)).not.toContainText(`${record.createdByName} · You`);
    await expect(
      observationForm(page).getByRole('textbox', { name: 'Candidate reviewer notes', exact: true }),
    ).toHaveValue('');
    await gate.release();
    await expect(
      comparison(page).getByRole('button', { name: 'Retry saved observation', exact: true }),
    ).toHaveCount(0);
    await expect(
      observationForm(page).getByRole('textbox', { name: 'Candidate reviewer notes', exact: true }),
    ).toHaveValue('');
  } finally {
    await gate.dispose();
  }
});

test('schema-valid foreign comparison bindings and altered text digests are refused before disclosure', async ({
  page,
}) => {
  await signIn(page);
  const { seed, run } = await prepareComparison(page, 'candidate comparison response refusal');
  const path = `/api${comparisonPath(seed, run.id)}`;
  const marker = 'Owned foreign final-text marker must never be displayed.';
  for (const changedIdentity of [true, false]) {
    const matcher = (url: URL) => url.pathname === path;
    await page.route(matcher, async (route) => {
      const upstream = await route.fetch();
      try {
        const response = parseContract(
          'candidate-comparison-workspace-response',
          await upstream.json(),
        );
        if (changedIdentity) {
          response.workspace.comparison.binding.runId = randomUUID();
          response.workspace.comparison.binding.comparisonSha256 = createHash('sha256')
            .update(candidateComparisonHashPayload(response.workspace.comparison))
            .digest('hex');
        } else response.workspace.comparison.observedText = marker;
        parseContract('candidate-comparison-workspace-response', response);
        await route.fulfill({ response: upstream, json: response });
      } finally {
        await upstream.dispose();
      }
    });
    try {
      await comparison(page)
        .getByRole('button', { name: 'Refresh comparison', exact: true })
        .click();
      await expect(comparison(page).getByRole('alert')).toContainText(
        'does not match this candidate',
      );
      await expect(observationForm(page)).toHaveCount(0);
      expect(await reviews(page).textContent()).not.toContain(marker);
    } finally {
      await page.unroute(matcher);
    }
    await comparison(page)
      .getByRole('button', { name: 'Try comparison again', exact: true })
      .click();
    await expect(comparison(page)).toContainText(
      'Extracted text matches the proposed replacement.',
    );
  }
});

test('an observation acknowledgement for different final bytes retains the exact retry intent and recovers the saved record', async ({
  page,
}) => {
  await signIn(page);
  const { seed, run } = await prepareComparison(
    page,
    'candidate observation acknowledgement refusal',
  );
  await draftObservation(page, 'matches-proposal', 'Owned acknowledgement-binding regression.');
  const path = `/api${observationPath(seed, run.id)}`;
  const matcher = (url: URL) => url.pathname === path;
  let tampered = false;
  await page.route(matcher, async (route) => {
    if (tampered || route.request().method() !== 'POST') {
      await route.fallback();
      return;
    }
    tampered = true;
    const upstream = await route.fetch();
    try {
      const response = parseContract('candidate-observation-response', await upstream.json());
      response.record.binding.finalSha256 = 'b'.repeat(64);
      parseContract('candidate-observation-response', response);
      await route.fulfill({ response: upstream, json: response });
    } finally {
      await upstream.dispose();
    }
  });
  try {
    await observationForm(page)
      .getByRole('button', { name: 'Save observation', exact: true })
      .click();
    await expect(comparison(page).getByRole('alert')).toContainText(
      'saved observation does not match',
    );
    await expect(
      comparison(page).getByRole('button', { name: 'Retry saved observation', exact: true }),
    ).toBeVisible();
    const replayed = page.waitForResponse(
      (item) => new URL(item.url()).pathname === path && item.request().method() === 'POST',
    );
    await comparison(page)
      .getByRole('button', { name: 'Retry saved observation', exact: true })
      .click();
    const record = (await contractResponse('candidate-observation-response', await replayed, 200))
      .record;
    await expect(observationHistory(page)).toContainText(record.notes);
    expect((await comparisonWorkspace(page, seed, run.id)).observations).toEqual([record]);
  } finally {
    await page.unroute(matcher);
  }
});
