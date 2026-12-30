import { test, expect } from './fixtures.js';
import { parseContract } from '@open-legal-workbench/contracts';
import type { Route } from '@playwright/test';
import { contractResponse, docxQuote, get } from './support/api.js';
import {
  candidateInspection,
  candidatePath,
  candidateReplacement,
  candidates,
  candidateWorkspace,
  openCandidate,
  seedCandidate,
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

test('an uncited source revocation evicts private candidate metadata before a delayed inspection is released', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedCandidate(page, 'candidate uncited revocation');
  await openCandidate(page, seed);
  const run = await startCandidate(page, seed);
  const inspection = await waitForCandidate(page, seed, run.id);
  const path = `/api${candidatePath(seed)}/${run.id}/inspection`;
  const gate = await responseGate(page, path, 'GET');
  try {
    await candidates(page).getByRole('button', { name: 'Inspect candidate', exact: true }).click();
    expect((await gate.captured()).status).toBe(200);
    await section(page, 'Files');
    await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, false);
    await section(page, 'Reviews');
    const protectedText = [
      seed.detail.review.title,
      docxQuote,
      candidateReplacement,
      inspection.finalSha256,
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

test('known preparation acknowledgements clear retry instructions after focus and hidden Activity reauthorization', async ({
  page,
  control,
}) => {
  await signIn(page);
  for (const hidden of [false, true]) {
    const seed = await seedCandidate(
      page,
      `candidate known late acknowledgement ${hidden ? 'hidden' : 'focused'}`,
    );
    await control.configureCandidateResponse(seed.matter.id, seed.detail.review.id, { hold: true });
    await openCandidate(page, seed);
    const path = `/api${candidatePath(seed)}`;
    const gate = await responseGate(page, path, 'POST');
    let requestHeld = false;
    let submit: () => void = () => {};
    const submission = new Promise<void>((resolve) => {
      submit = resolve;
    });
    const matcher = (url: URL) => url.pathname === path;
    const holdSubmission = async (route: Route) => {
      if (route.request().method() === 'POST') {
        requestHeld = true;
        await submission;
      }
      await route.fallback();
    };
    if (!hidden) await page.route(matcher, holdSubmission);
    const reauthorize = async () => {
      const reauthorized = page.waitForResponse(
        (item) => new URL(item.url()).pathname === `${path}/workspace`,
      );
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      expect((await reauthorized).status()).toBe(200);
      await expect(candidates(page)).toBeVisible();
    };
    try {
      await candidates(page)
        .getByRole('button', { name: 'Prepare candidate', exact: true })
        .click();
      if (!hidden) {
        // The focus read legitimately sees no run before this actual request is submitted.
        await expect.poll(() => requestHeld).toBe(true);
        await reauthorize();
        expect((await candidateWorkspace(page, seed)).runs).toEqual([]);
        submit();
      }
      const captured = await gate.captured();
      expect(captured.status).toBe(202);
      const { run } = parseContract('candidate-run-response', captured.body);
      if (hidden) {
        await reauthorize();
        await section(page, 'Files');
      }
      const delivered = page.waitForResponse(
        (item) => new URL(item.url()).pathname === path && item.request().method() === 'POST',
      );
      await gate.release();
      await (await delivered).finished();
      if (hidden) {
        const reopened = page.waitForResponse(
          (item) => new URL(item.url()).pathname === `${path}/workspace`,
        );
        await section(page, 'Reviews');
        await showCandidate(page);
        expect((await reopened).status()).toBe(200);
      }
      await expect(candidates(page)).not.toContainText('outcome is unconfirmed');
      await expect(
        candidates(page).getByRole('button', { name: 'Retry saved preparation', exact: true }),
      ).toHaveCount(0);
      await expect.poll(() => control.candidateRequestCount(run.id)).toBe(1);
      await expect(candidates(page).getByRole('status')).toContainText('Preparing candidate');
      expect((await candidateWorkspace(page, seed)).runs.map((item) => item.id)).toEqual([run.id]);
      await control.releaseCandidateResponse(run.id);
      await waitForCandidate(page, seed, run.id);
      expect(await control.candidateRequestCount(run.id)).toBe(1);
    } finally {
      submit();
      if (!hidden) await page.unroute(matcher, holdSubmission);
      await gate.dispose();
    }
  }
});

test('an equally authorized account cannot inherit a delayed private candidate inspection', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedCandidate(page, 'candidate account fence');
  await openCandidate(page, seed);
  const run = await startCandidate(page, seed);
  const inspection = await waitForCandidate(page, seed, run.id);
  const gate = await responseGate(page, `/api${candidatePath(seed)}/${run.id}/inspection`, 'GET');
  try {
    await candidates(page).getByRole('button', { name: 'Inspect candidate', exact: true }).click();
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
    // Final SHA is already visible in the separately authorized comparison. Raw SHA belongs
    // exclusively to this delayed manual validation inspection and detects inherited content.
    const observed = await observeForbiddenReviewContent(page, [inspection.rawSha256]);
    await gate.release();
    await showCandidate(page);
    await expect(candidateInspection(page)).toHaveCount(0);
    expect(await reviews(page).textContent()).not.toContain(inspection.rawSha256);
    expect(await observed()).toBe(false);
  } finally {
    await gate.dispose();
  }
});

test('hidden candidate inspection cannot repopulate cached content and return requires a fresh authorized read', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedCandidate(page, 'candidate hidden response');
  await openCandidate(page, seed);
  const run = await startCandidate(page, seed);
  const inspection = await waitForCandidate(page, seed, run.id);
  const gate = await responseGate(page, `/api${candidatePath(seed)}/${run.id}/inspection`, 'GET');
  try {
    await candidates(page).getByRole('button', { name: 'Inspect candidate', exact: true }).click();
    expect((await gate.captured()).status).toBe(200);
    await section(page, 'Files');
    await gate.release();
    // The independently authorized comparison has already shown final SHA. Raw SHA remains
    // unique to the delayed inspection, so its arrival would be new hidden disclosure.
    expect(await page.locator('body').textContent()).not.toContain(inspection.rawSha256);
    const refresh = page.waitForResponse(
      (item) => new URL(item.url()).pathname === `/api${candidatePath(seed)}/workspace`,
    );
    await section(page, 'Reviews');
    await showCandidate(page);
    expect((await refresh).status()).toBe(200);
    await expect(candidateInspection(page)).toHaveCount(0);
    await candidates(page).getByRole('button', { name: 'Inspect candidate', exact: true }).click();
    await expect(candidateInspection(page)).toContainText('Unapproved');
    expect(
      (await get(page, 'candidate-run-response', `${candidatePath(seed)}/${run.id}`)).run.phase,
    ).toBe('committed');
  } finally {
    await gate.dispose();
  }
});
